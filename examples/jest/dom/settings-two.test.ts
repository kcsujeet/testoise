// With its twin: a setting that a test file gives an installed package is gone in the next file.
import { expect, it } from "@jest/globals";
import { configure, getConfig } from "@testing-library/dom";

it("finds the package's own setting, then changes it", () => {
	expect(getConfig().testIdAttribute).toBe("data-testid");
	configure({ testIdAttribute: "data-two" });
	expect(getConfig().testIdAttribute).toBe("data-two");
});
