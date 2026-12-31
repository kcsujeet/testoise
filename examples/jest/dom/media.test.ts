// `matchMedia` as jsdom 31 has it, on a screen of 1024 by 768. A project with an older jsdom has none.
import { expect, it, jest } from "@jest/globals";

const page = globalThis as any,
	old = page.__minidom ? page.__jsdom < 31 : !page.matchMedia;

it("answers media queries, and only where the project's jsdom would", () => {
	if (old) return void expect(window.matchMedia).toBeUndefined();
	const yes = [
		"",
		"all",
		"screen",
		"(min-width: 600px)",
		"(MAX-width:1024px)",
		"only screen and (min-width: 40em)",
		"not print",
		"(orientation: landscape)",
		"(400px <= width < 1100px)",
		"print, (hover: hover)",
		"(prefers-color-scheme: light)",
		"(min-width: 600px) and (min-height: 700px)",
		"not (max-width: 600px)",
		"(hover)",
	];
	const no = [
		"print",
		"(max-width: 600px)",
		"(prefers-color-scheme: dark)",
		"(prefers-reduced-motion: reduce)",
		"(prefers-reduced-motion)",
		"not screen",
		"(unheard-of: 1)",
		"not (unheard-of: 1)",
		"&&&",
	];
	expect(yes.filter((q) => !window.matchMedia(q).matches)).toEqual([]);
	expect(no.filter((q) => window.matchMedia(q).matches)).toEqual([]);
	expect(window.matchMedia("screen and (MIN-width:600px)").media).toBe(
		"screen and (min-width: 600px)",
	);
	expect(window.matchMedia("&&&").media).toBe("not all");
});

it("tells listeners of an event sent to it", () => {
	if (old) return;
	const list = window.matchMedia("(min-width: 600px)");
	const [first, second] = [jest.fn(), jest.fn()];
	list.addListener(first);
	list.onchange = second;
	list.dispatchEvent(new MediaQueryListEvent("change", { matches: false }));
	list.removeListener(first);
	list.onchange = null;
	list.dispatchEvent(new MediaQueryListEvent("change"));
	expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
	expect(list).toBeInstanceOf(EventTarget);
});
