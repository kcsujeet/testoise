/// <reference path="../../../node_modules/bun-types/test-globals.d.ts" />
// The tests that overdraw is tried on, in each runner. `overdraw.test.ts` starts them; the name keeps `bun test` away.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BigForm } from "./BigForm.js";
import { Price } from "./Price.js";

afterEach(cleanup);

describe("BigForm", () => {
	it("needs the price only", () => {
		render(<BigForm />);
		fireEvent.change(screen.getByLabelText("price"), {
			target: { value: "5" },
		});
		expect(screen.getByText("total 5")).toBeTruthy();
	});

	it("needs the price only, found through what render returns", () => {
		expect.assertions(1);
		const { getByText } = render(<BigForm />);
		expect(getByText("total 1")).toBeTruthy();
	});

	it("needs all of it", () => {
		render(<BigForm />);
		fireEvent.click(screen.getByText("save"));
		expect(screen.getByText("row 3")).toBeTruthy();
		expect(screen.getByText("total 1")).toBeTruthy();
	});

	it("holds the mouse on a row, found without screen", () => {
		const { getByText } = render(<BigForm />);
		fireEvent.mouseDown(getByText("row 3"));
		expect(getByText("total 1")).toBeTruthy();
	});

	it("compares the price with a row", () => {
		const { getByText } = render(<BigForm />);
		expect(getByText("total 1")).not.toBe(getByText("row 3"));
	});

	it("is about something that is not on the page", () => {
		render(<BigForm />);
		screen.getByText("total 1");
		expect(1 + 1).toBe(2);
	});

	it("is about something that is missing", () => {
		render(<BigForm />);
		screen.getByText("total 1");
		expect(screen.queryByText("gone")).toBeNull();
	});

	it("draws two screens", () => {
		const { getByText, unmount } = render(<BigForm />);
		expect(getByText("total 1")).toBeTruthy();
		unmount();
		render(<BigForm />);
		expect(screen.getByText("row 4")).toBeTruthy();
	});

	// overdraw-ok: the form passes the price down
	it("is fine as it is", () => {
		render(<BigForm />);
		expect(screen.getByText("total 1")).toBeTruthy();
	});

	it("renders the component itself", () => {
		render(<Price />);
		expect(screen.getByText("total 1")).toBeTruthy();
	});

	describe("drawn in a hook", () => {
		beforeEach(() => {
			render(<BigForm />);
		});

		it("needs the price only", async () => {
			expect(await screen.findByText("total 1")).toBeTruthy();
		});
	});
});
