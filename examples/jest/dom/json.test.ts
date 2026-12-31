import { expect, it } from "@jest/globals";

it("writes an element as an empty object, which a replacer still sees as an element", () => {
	const div = document.createElement("div");
	document.body.append(div);
	expect(JSON.stringify({ div })).toBe('{"div":{}}');
	expect(
		JSON.stringify({ div }, (key, v) => (key === "div" ? String(v) : v)),
	).toBe('{"div":"[object HTMLDivElement]"}');
	expect(
		JSON.stringify({ div }, (_, v) => (v instanceof Element ? v.tagName : v)),
	).toBe('{"div":"DIV"}');
	div.remove();
});

it("copies an element whose style was only looked at without a style of its own", () => {
	const div = document.createElement("div");
	expect(div.style.color).toBe("");
	expect((div.cloneNode() as Element).hasAttribute("style")).toBe(false);
});
