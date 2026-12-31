# A `describe` callback runs after the file has loaded; a file that imports from 'vitest' has Vitest's inline snapshots.
cat > later.test.ts <<'END'
import { describe, expect, test } from "vitest";
console.log("top");
describe("outer", () => {
  console.log("outer", cases.length);
  describe("inner", () => {
    console.log("inner");
    for (const c of cases) test(`case ${c}`, () => {});
  });
  console.log("outer end");
});
describe("second", () => {
  console.log("second");
  test("snapshots", () => {
    expect(/a\.b/).toMatchInlineSnapshot(`/a\\\\\\.b/`);
    expect(() => {
      throw new TypeError("no");
    }).toThrowErrorMatchingInlineSnapshot(`[TypeError: no]`);
    expect({ a: 1 }).toMatchInlineSnapshot(`
		{
		  "a": 1,
		}
	`);
  });
});
const cases = [1, 2];
END
