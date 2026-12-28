// The same file twice: nothing a file changes is left for the next one.
import { expect, it, vi } from "vitest";
import { count } from "./counter.js";

it("finds everything as new", () => {
	expect([count.n, localStorage.length, document.title]).toEqual([0, 0, ""]);
	expect([location.pathname, process.env.LEFT, "left" in window]).toEqual([
		"/",
		undefined,
		false,
	]);
	expect(Date.now()).toBeGreaterThan(1e12);
});

it("leaves a mess", () => {
	count.n++;
	localStorage.setItem("a", "1");
	document.title = "x";
	history.pushState(null, "", "/left");
	process.env.LEFT = "1";
	Object.assign(window, { left: 1 });
	vi.useFakeTimers({ now: 0 });
	expect(Date.now()).toBe(0);
});
