import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "@jest/globals";

let folder = "";
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("writes a new inline snapshot", () => {
	folder = mkdtempSync(join(__dirname, "fixtures", ".inline-"));
	const test = join(folder, "new.test.js");
	writeFileSync(
		test,
		'test("new", () => { expect({ a: 1 }).toMatchInlineSnapshot(); });\n',
	);
	writeFileSync(
		join(folder, "jest.config.mjs"),
		`import { withTestoiseDom } from "../../../../../dist/jest/config.js";
export default withTestoiseDom({ prettierPath: "<rootDir>/../prettier.cjs", transform: {} });`,
	);
	execFileSync(
		"node",
		[
			require.resolve("jest/bin/jest"),
			"-c",
			join(folder, "jest.config.mjs"),
			"--ci=false",
		],
		{ stdio: "pipe" },
	);
	expect(readFileSync(test, "utf8")).toContain('"a": 1');
});
