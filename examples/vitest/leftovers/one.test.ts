import * as library from "react";
import { expect, it } from "vitest";

// A name set beside a package's first load has to go with this file all the same.
const before = "LEFT_OVER" in globalThis;
(globalThis as any).LEFT_OVER = 1;

it("starts without the names another file put on the page", () => {
	expect(library.version).toBeDefined();
	expect(before).toBe(false);
});
