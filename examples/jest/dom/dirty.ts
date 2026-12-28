import { expect } from "@jest/globals";

// biome-ignore lint/suspicious/noExplicitAny: a name put on the window by hand
const page = globalThis as any;

// The window's own things as the page first has them. Each file must find these, whichever ran before it.
const own = () => ({
	scrollTo: String(page.scrollTo),
	matchMedia: String(page.matchMedia),
	width: innerWidth,
	observer: typeof page.ResizeObserver,
	read: String(localStorage.getItem),
	language: navigator.language,
	share: typeof page.navigator.share,
	online: navigator.onLine,
	into: String(page.Element.prototype.scrollIntoView),
});
// `process` is the one place two test files can both reach.
const first = () => ((process as any).__firstOwn ??= own());

export function dirty() {
	first();
	page.scrollTo = () => "left";
	page.matchMedia = () => "left";
	page.innerWidth = 5;
	delete page.ResizeObserver;
	localStorage.getItem = () => "left";
	for (const [k, v] of [
		["language", "left"],
		["share", () => 1],
		["onLine", false],
	])
		Object.defineProperty(navigator, k as string, {
			value: v,
			configurable: true,
		});
	page.Element.prototype.scrollIntoView = () => "left";
	document.body.innerHTML = "<p>left behind</p>";
	document.body.className = "left";
	document.title = "left";
	document.cookie = "left=1";
	localStorage.setItem("left", "1");
	history.pushState({}, "", "/left");
	page.left = true;
	Array.prototype.at = () => "left";
	Date.now = () => 5;
	expect.extend({ toBeLeft: () => ({ pass: true, message: () => "" }) });
	expect.setState({ left: true } as object);
	// Bun has no such things.
	expect.addEqualityTesters?.([
		(a, b) => (a === 1 && b === 2 ? true : undefined),
	]);
	expect.addSnapshotSerializer?.({
		test: (v) => v === "left",
		serialize: () => "changed",
	});
	addEventListener("ping", () => {
		page.heard = true;
	});
}

const passes = (check: () => void) => {
	try {
		check();
		return true;
	} catch {
		return false;
	}
};

/** What an earlier file left on this page. */
export function traces() {
	page.heard = false;
	dispatchEvent(new Event("ping"));
	return Object.entries({
		body: document.body.innerHTML !== "",
		class: document.body.className !== "",
		title: document.title !== "",
		cookie: document.cookie !== "",
		storage: localStorage.length > 0,
		address: location.pathname !== "/",
		...Object.fromEntries(
			Object.entries(own()).map(([k, v]) => [k, v !== (first() as any)[k]]),
		),
		global: "left" in page,
		array: [1].at(0) !== 1,
		listener: page.heard,
		clock: Date.now() === 5,
		matcher: "toBeLeft" in expect(1),
		state: "left" in expect.getState(),
		equality: passes(() => expect(1).toEqual(2)),
	})
		.filter(([, left]) => left)
		.map(([name]) => name);
}
