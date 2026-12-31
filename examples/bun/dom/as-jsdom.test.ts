// What the page does differently where it stands in for a project's jsdom, and only there.
import { expect, jest, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const g = globalThis as any;

test("a page that replaces no jsdom is as a browser's", () => {
	expect("movementX" in new g.MouseEvent("mousemove")).toBe(true);
	expect(typeof g.PointerEvent).toBe("function");
	expect(Object.getOwnPropertySymbols(g.document.createElement("div"))).toEqual(
		[],
	);
});

// The version is read as the page is made, from the folder the process stands in: a process of its own.
const script = (page: string) => `
const { JSDOM, VirtualConsole } = require(${JSON.stringify(page)});
const told = [], vc = new VirtualConsole().on("jsdomError", (e) => told.push(e.type));
const w = new JSDOM("<div><b></b></div>", { virtualConsole: vc }).window;
const d = w.document, div = d.querySelector("div"), b = d.querySelector("b");
const before = Reflect.ownKeys(b).filter((k) => typeof k === "symbol").length;
const inside = w.Object.getOwnPropertySymbols(b)[0];
const seen = [];
div.addEventListener("x", (e) => seen.push("div " + e.eventPhase), true);
b.addEventListener("x", () => { seen.push("b"); queueMicrotask(() => seen.push("microtask")); });
b.addEventListener("x", () => seen.push("b again"));
d.addEventListener("x", (e) => { seen.push("document " + e.eventPhase); e.stopPropagation(); });
w.addEventListener("x", () => seen.push("window"));
const original = b[inside].dispatchEvent;
b[inside].dispatchEvent = async function (at) {
	for (const [item, phase] of [[this._getTheParent(), "capturing"], [this, "bubbling"], [this._getTheParent()._getTheParent()._getTheParent()._getTheParent(), "bubbling"]])
		for (const l of item._eventListeners.x ?? [])
			if (l.options.capture === (phase === "capturing")) { l.callback.call(null, at); await null; }
};
(async () => {
	await b.dispatchEvent(new w.Event("x", { bubbles: true }));
	b[inside].dispatchEvent = original;
	const own = Object.hasOwn(b, "dispatchEvent");
	b.addEventListener("y", () => { throw new Error("no"); });
	b.dispatchEvent(new w.Event("y"));
	const e = new w.MouseEvent("mousemove");
	console.log(JSON.stringify({ before, own, seen, told, movement: "movementX" in e, pointer: typeof w.PointerEvent }));
})();
`;

// Bun's own page: the bytes of a blob are Bun's to give.
const blob = `
const b = new Blob(["h", "i"]);
const inside = Object.getOwnPropertySymbols(b)[0];
console.log(JSON.stringify({ text: String(b[inside]._buffer), pointer: typeof PointerEvent }));
`;

const asJsdom26 = (args: string[]) => {
	const dir = mkdtempSync(join(tmpdir(), "as-jsdom-"));
	try {
		mkdirSync(join(dir, "node_modules/jsdom"), { recursive: true });
		writeFileSync(
			join(dir, "node_modules/jsdom/package.json"),
			'{"name":"jsdom","version":"26.0.0"}',
		);
		const run = Bun.spawnSync([process.execPath, ...args], { cwd: dir });
		expect(run.stderr.toString()).toBe("");
		return JSON.parse(run.stdout.toString());
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};
const built = (file: string) => join(import.meta.dir, "../../../dist", file);

test("a page that replaces jsdom 26 does as it does", () => {
	expect(asJsdom26(["-e", script(built("jsdom.cjs"))])).toEqual({
		before: 0,
		own: false,
		// the microtask of one listener runs before the next listener
		seen: ["div 1", "b", "microtask", "b again", "document 3"],
		told: ["unhandled exception"],
		movement: false,
		pointer: "undefined",
	});
});
test("a blob's bytes are behind its own symbol, as on jsdom", () => {
	expect(asJsdom26(["--preload", built("bun/config.js"), "-e", blob])).toEqual({
		text: "hi",
		pointer: "undefined",
	});
});

test("what the page cannot do is reported to a spy on console.error", () => {
	const spy = jest.spyOn(console, "error").mockImplementation(() => {});
	window.alert("hello");
	const said = spy.mock.calls.map(([e]) => (e as Error).message);
	spy.mockRestore();
	expect(said).toEqual(["Not implemented: window.alert"]);
});

test("a function put in place of console.error is not told of what the page cannot do", () => {
	const was = console.error;
	let told = 0;
	console.error = () => told++;
	window.alert("hello");
	console.error = was;
	expect(told).toBe(0);
});
