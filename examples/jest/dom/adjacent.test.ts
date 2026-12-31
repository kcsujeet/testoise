import { expect, it } from "@jest/globals";

it("takes insertAdjacent positions in any letter case, and refuses other words", () => {
	document.body.innerHTML = "<p><i></i></p>";
	const p = document.querySelector("p")!;
	p.insertAdjacentHTML("beforeEnd" as InsertPosition, "<b></b>");
	p.insertAdjacentText("AfterBegin" as InsertPosition, "a");
	expect(document.body.innerHTML).toBe("<p>a<i></i><b></b></p>");
	expect(() => p.insertAdjacentHTML("inside" as InsertPosition, "x")).toThrow(
		expect.objectContaining({ name: "SyntaxError" }),
	);
});

it("reads a named character reference", () => {
	document.body.innerHTML = "<p>&Cross;&times;</p>";
	expect(document.body.textContent).toBe("\u2a2f\u00d7");
});
