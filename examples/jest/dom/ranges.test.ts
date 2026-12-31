import { expect, it } from "@jest/globals";

it("compares ranges and finds nodes in them", () => {
	document.body.innerHTML = "<p>one</p><p>two <b>bold</b></p><p>three</p>";
	const [a, b, c] = document.querySelectorAll("p") as unknown as Element[];
	const range = (from: Node, i: number, to: Node, j: number) => {
		const r = document.createRange();
		r.setStart(from, i);
		r.setEnd(to, j);
		return r;
	};
	const first = range(document.body, 0, document.body, 1);
	const middle = range(b as Node, 0, b as Node, 2);
	expect(first.compareBoundaryPoints(Range.START_TO_START, middle)).toBe(-1);
	expect(first.compareBoundaryPoints(Range.END_TO_START, middle)).toBe(1 - 2);
	expect(middle.compareBoundaryPoints(Range.END_TO_END, first)).toBe(1);
	expect(middle.compareBoundaryPoints(Range.END_TO_END, middle)).toBe(0);
	expect(
		[a, b, document.querySelector("b"), c].map((n) =>
			middle.intersectsNode(n as Node),
		),
	).toEqual([false, true, true, false]);
});

it("fills in an event the old way", () => {
	const e = document.createEvent("MouseEvent");
	e.initMouseEvent(
		"click",
		true,
		true,
		window,
		1,
		0,
		0,
		7,
		8,
		true,
		false,
		false,
		false,
		2,
		null,
	);
	expect([
		e.type,
		e.bubbles,
		e.clientX,
		e.clientY,
		e.ctrlKey,
		e.button,
	]).toEqual(["click", true, 7, 8, true, 2]);
});

it("copies the part of an element that a range covers", () => {
	document.body.innerHTML = "<p>one <b>two</b> three</p>";
	const p = document.querySelector("p") as Element;
	const r = document.createRange();
	r.setStart(p.firstChild as Node, 2);
	r.setEnd(p, 2);
	expect(r.toString()).toBe("e two");
	expect(r.cloneContents().childNodes).toHaveLength(2);
});
