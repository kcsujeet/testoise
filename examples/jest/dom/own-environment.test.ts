import { expect, it } from "@jest/globals";
import { build } from "./fixtures/build.js";

const own = () => (globalThis as any).fromOwnEnvironment;

it("keeps what the project's own environment adds", () => {
	expect(own().events).toEqual(
		expect.arrayContaining(["setup", "run_start", "test_start"]),
	);
});

it("still has a page", () => {
	document.body.innerHTML = "<p>hello</p>";
	expect(document.querySelector("p")?.textContent).toBe("hello");
});

it("gets the build of a package that the environment asks for", () => {
	expect(build).toBe("node");
});
