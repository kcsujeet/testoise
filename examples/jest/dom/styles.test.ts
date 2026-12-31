import { expect, it } from "@jest/globals";

const style = (k: string, v: string) => {
	const e = document.createElement("div");
	e.style.setProperty(k, v);
	return e.style.getPropertyValue(k);
};

it("drops a value no browser can read", () => {
	for (const [k, v] of [
		["width", "NaNpx"],
		["width", "12"],
		["color", "banana"],
		["margin", "1px 2px 3px 4px 5px"],
		["opacity", "undefined"],
	])
		expect([k, v, style(k!, v!)]).toEqual([k, v, ""]);
});

it("keeps the old value when the new one is wrong", () => {
	const e = document.createElement("div");
	e.style.width = "10px";
	e.style.width = "NaNpx";
	expect(e.style.width).toBe("10px");
});

it("keeps what is worked out later", () => {
	expect(style("width", "calc(100% - 10px)")).toContain("calc(");
	expect(style("color", "var(--mine)")).toBe("var(--mine)");
	expect(style("--mine", "anything at all")).toBe("anything at all");
});
