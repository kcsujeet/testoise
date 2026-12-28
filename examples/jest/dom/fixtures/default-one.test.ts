// With its twin: a value that a test file puts inside an installed package is gone in the next file.
import { expect, it } from "@jest/globals";
import { defaults } from "greeter";

it("finds the package's own default, then changes it", () => {
	expect(defaults.greeting).toBe("hello");
	defaults.greeting = "one";
});
