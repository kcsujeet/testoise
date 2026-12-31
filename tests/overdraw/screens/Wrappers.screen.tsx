/// <reference path="../../../node_modules/bun-types/test-globals.d.ts" />
// Tests of parts that sit in general wrappers. `overdraw.test.ts` starts them.
import { cleanup, render, screen } from "@testing-library/react";
import { Account } from "./Account.js";

afterEach(cleanup);

describe("Account", () => {
	it("checks fields that are handed to a panel", () => {
		render(<Account />);
		expect(screen.getByLabelText("street")).toBeTruthy();
		expect(screen.getByLabelText("city")).toBeTruthy();
	});

	it("checks words that are handed to a box", () => {
		render(<Account />);
		expect(screen.getByText("remember to save")).toBeTruthy();
	});

	it("checks a button by the words that are handed to it", () => {
		render(<Account />);
		expect(screen.getByRole("button", { name: "send" })).toBeTruthy();
	});

	it("checks a field that a function handed in draws", () => {
		render(<Account />);
		expect(screen.getByLabelText("nickname")).toBeTruthy();
	});

	it("needs the price, which is inside a panel", () => {
		render(<Account />);
		expect(screen.getByText("total 1")).toBeTruthy();
	});

	it("needs a title the panel writes", () => {
		render(<Account />);
		expect(screen.getByText("Address")).toBeTruthy();
	});
});
