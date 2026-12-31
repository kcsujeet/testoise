// The other side of mock-package.test.ts: no mock here, and nothing another file changed in the package.
import { expect, it } from "@jest/globals";

it("gets the real package, as it came", () => {
	const vue = require("vue");
	expect(vue.version).toMatch(/^3\./);
	expect(vue.left).toBeUndefined();
	vue.left = true;
});
