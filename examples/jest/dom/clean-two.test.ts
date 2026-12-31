// Two files that both dirty the page. Whichever runs second must find it clean.
import { expect, it } from "@jest/globals";
import { dirty, traces } from "./dirty.js";

it("starts on a clean page", () => {
	expect(traces()).toEqual([]);
	dirty();
	expect(traces()).not.toEqual([]);
});
