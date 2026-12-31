// Both files end while the package still waits. The second one must not find it waiting.
import { expect, it } from "@jest/globals";

const { touch, hears } = require("toucher");

it("starts with a package that listens", () => {
	expect(hears()).toBe(true);
	touch();
	expect(hears()).toBe(false);
});
