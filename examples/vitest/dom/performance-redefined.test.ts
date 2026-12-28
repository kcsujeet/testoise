// A file that defines over `performance`: Vitest reads it off the worker between files, so the next file must find it there.
import { expect, test } from "vitest";

test("performance can be taken away for one file", () => {
	Object.defineProperty(window, "performance", { value: undefined });
	expect(window.performance).toBeUndefined();
});
