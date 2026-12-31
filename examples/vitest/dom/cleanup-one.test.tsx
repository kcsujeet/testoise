// The same file twice: Testing Library is loaded once, and its own clean-up has to run in both.
import { render } from "@testing-library/react";
import React from "react";
import { expect, it } from "vitest";

it("draws", () => {
	render(<p>first</p>);
	expect(document.body.textContent).toBe("first");
});

it("starts the next test on an empty page", () => {
	expect(document.body.innerHTML).toBe("");
});
