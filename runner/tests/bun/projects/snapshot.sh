# Snapshots: Bun's own text of a value (not Jest's), in the files and in the call; a line too long for its diff; property
# matchers; a file written by Jest; a text of Jest's in a file of Bun's.
cat > a.test.ts <<'T'
import { test, expect } from "bun:test";
const el = (type: any, props: any, key: any = null) => ({ $$typeof: Symbol.for("react.transitional.element"), type, key, props, ref: null });
class Point { b = 1; a = 'two\nlines "q" \\' }
const long = "M0 " + "L12.5 9 ".repeat(300) + "Z";
test("values", () => {
	expect.assertions(5);
	expect([1, -0, "s", new Map([[1, { a: 1 }]]), new Set([1]), { s: new Set(), m: new Map() }, new Point(), () => 1, class K {}]).toMatchSnapshot();
	expect(el("div", { className: "x", list: [1, 2], children: ["hi", el("span", {})] }, "k")).toMatchSnapshot("element");
	expect({ d: long, list: [long + "\\end", `${long}\n${long}`] }).toMatchSnapshot("long lines");
	expect({ at: new Date(), id: 7, n: { k: "v", when: new Date() } }).toMatchSnapshot({ at: expect.any(Date), n: { when: expect.any(Date) } }, "matchers");
	expect("a\nb").toMatchSnapshot();
});
test("thrown", () => {
	expect(() => { throw new Error("boom\nbang") }).toThrowErrorMatchingSnapshot();
	expect({ a: [1] }).toMatchInlineSnapshot();
});
T
cat > jest.test.ts <<'T'
import { test, expect } from "bun:test";
test("kept", () => {
	expect({ a: () => 1, s: new Set([1]) }).toMatchSnapshot();
});
T
cat > mixed.test.ts <<'T'
import { test, expect } from "bun:test";
test("jest text", () => {
	expect({ a: () => 1 }).toMatchSnapshot();
	expect({ b: () => 1 }).toMatchInlineSnapshot(`
	  {
	    "b": [Function],
	  }
	`);
});
T
mkdir __snapshots__
printf '// Jest Snapshot v1, https://goo.gl/fbAQLP\n\nexports[`kept 1`] = `\n{\n  "a": [Function],\n  "s": Set {\n    1,\n  },\n}\n`;\n' > __snapshots__/jest.test.ts.snap
printf '// Bun Snapshot v1, https://bun.sh/docs/test/snapshots\n\nexports[`jest text 1`] = `\n{\n  "a": [Function],\n}\n`;\n' > __snapshots__/mixed.test.ts.snap
