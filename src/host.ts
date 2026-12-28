// What Node gives a page, the same for every test runner.
import { existsSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import zlib from "node:zlib";

// What a page takes from Node as it is.
export const lent = [
	"queueMicrotask",
	"setTimeout",
	"clearTimeout",
	"setInterval",
	"clearInterval",
	"setImmediate",
	"clearImmediate",
	"structuredClone",
	"fetch",
	"Headers",
	"Request",
	"Response",
	"FormData",
	"Blob",
	"File",
	"URL",
	"URLSearchParams",
	"AbortController",
	"AbortSignal",
	"TextEncoder",
	"TextDecoder",
	"crypto",
	"atob",
	"btoa",
	"WebSocket",
	"MessageChannel",
	"MessagePort",
	"MessageEvent",
	"ReadableStream",
	"WritableStream",
	"TransformStream",
	"DOMException",
	"BroadcastChannel",
	"performance",
	"process",
	"Buffer",
];
// Node keeps a file's time and state in plain sight, so `toEqual` would tell two equal files apart. A page's File does not.
const NodeFile = File;
export class PageFile extends File {
	constructor(...a: ConstructorParameters<typeof File>) {
		super(...a);
		for (const k of Object.getOwnPropertySymbols(this))
			Reflect.defineProperty(this, k, { enumerable: false });
	}
	static [Symbol.hasInstance](v: unknown) {
		return v instanceof NodeFile;
	}
}
Object.defineProperty(PageFile, "name", { value: "File" });
// Bun's `Blob` is its `File` too, with a time of its own that cannot be written. A blob in a page has none.
const NodeBlob = Blob;
// A jsdom blob keeps its bytes behind an own symbol, and React's tests read them there, without waiting. Bun has a
// blob's bytes in memory at once. The compiled program lets nobody stand in for `Object.getOwnPropertySymbols`
// (dom/as-jsdom.ts), so a page's blob carries the symbol from the start, where the project has a jsdom.
const INSIDE = Symbol("impl");
const inside: PropertyDescriptor & ThisType<Blob> = {
	configurable: true,
	get() {
		const blob = this;
		return {
			get _buffer() {
				const read = (globalThis as any).Bun?.peek(blob.arrayBuffer());
				return read instanceof ArrayBuffer ? Buffer.from(read) : undefined;
			},
		};
	},
};
export class PageBlob extends Blob {
	constructor(...a: ConstructorParameters<typeof Blob>) {
		super(...a);
		Object.defineProperty(this, "lastModified", {
			configurable: true,
			writable: true,
			value: undefined,
		});
		if ((globalThis as any).__jsdom)
			Object.defineProperty(this, INSIDE, inside);
	}
	static [Symbol.hasInstance](v: unknown) {
		return v instanceof NodeBlob;
	}
}
Object.defineProperty(PageBlob, "name", { value: "Blob" });
// Each page has its own clock, so a jump in one never reaches the test runner's.
export const ownPerf = () => {
	const p: any = {};
	for (
		let o = performance;
		o && o !== Object.prototype;
		o = Object.getPrototypeOf(o)
	)
		for (const k of Object.getOwnPropertyNames(o))
			if (k !== "constructor" && !Object.hasOwn(p, k)) {
				const v = (performance as any)[k];
				Object.defineProperty(p, k, {
					value: typeof v === "function" ? v.bind(performance) : v,
					configurable: true,
					writable: true,
					enumerable: true,
				});
			}
	return p;
};
// jsdom up to 26 writes a style value as its `cssstyle` 4 does (`8px 0px`, `hsl()` as `rgb()`, names it has never heard of
// dropped). That is a long list of habits, so the project's own copy says what each value becomes; once per value.
let Declaration: any,
	mark = "";
const needed = () => {
	if (mark) writeFileSync(mark, "");
	mark = "";
};
const said = new Map<string, string>();
const oldCss = (
	name: string,
	value: string,
	byName: boolean,
): string | undefined => {
	if (Declaration === undefined) {
		needed();
		try {
			let at = createRequire(`${process.cwd()}/x.js`);
			for (const step of ["jest-environment-jsdom", "jsdom"])
				try {
					at = createRequire(at.resolve(`${step}/package.json`));
				} catch {}
			Declaration = at("cssstyle").CSSStyleDeclaration;
		} catch {
			Declaration = null;
		}
	}
	if (!Declaration) return;
	const key = `${byName}\n${name}\n${value}`;
	let out = said.get(key);
	if (out === undefined) {
		const d = new Declaration();
		if (byName) d.setProperty(name, value);
		else
			d[
				name
					.replace(/^-(\w)/, "$1")
					.replace(/-(\w)/g, (_, c) => c.toUpperCase())
			] = value;
		said.set(key, (out = d.getPropertyValue(name)));
	}
	return out;
};
// Its computed colours too (`red` as `rgb(255, 0, 0)`), by jsdom's own helper.
let colour: any;
const oldColor = (value: string): string => {
	if (colour === undefined) {
		needed();
		try {
			let at = createRequire(`${process.cwd()}/x.js`);
			try {
				at = createRequire(at.resolve("jest-environment-jsdom/package.json"));
			} catch {}
			colour = at(
				at
					.resolve("jsdom/package.json")
					.replace(/package\.json$/, "lib/jsdom/living/helpers/colors.js"),
			).getComputedOrUsedColor;
		} catch {
			colour = null;
		}
	}
	return colour ? colour(value) : value;
};
// What a short form (`border: 2px solid red`) says for one of its parts, as that jsdom takes it apart.
const oldPart = (short: string, value: string, part: string): string => {
	if (!Declaration && oldCss("width", "0", true) === undefined) return "";
	const d = new Declaration();
	d.setProperty(short, value);
	return d.getPropertyValue(part);
};
// A short form in computed style is put together from what was written and then the resolved colours of its parts.
const oldWhole = (
	name: string,
	value: string,
	parts: [string, string][],
): string => {
	if (!Declaration && oldCss("width", "0", true) === undefined) return value;
	const d = new Declaration();
	if (value) d.setProperty(name, value);
	for (const [part, v] of parts) d.setProperty(part, v);
	return d[name.replace(/-(\w)/g, (_, c) => c.toUpperCase())]; // (the getter composes it; getPropertyValue says what was written)
};
// Loaded before the files split off if the last run needed them (`at`: the file that says so), so that each does not load
// them again and a suite that writes no styles does not load them at all.
export const loadOldStyles = (at: string) => {
	if (!existsSync(at)) return void (mark = at);
	oldCss("width", "0", true);
	oldColor("red");
};
// Node's own network modules for XMLHttpRequest, and the fetch from before the page wrapped it.
export const lendHttp = (g: any) => {
	Object.defineProperty(g, "__oldWhole", {
		configurable: true,
		value: oldWhole,
	});
	Object.defineProperty(g, "__oldPart", { configurable: true, value: oldPart });
	Object.defineProperty(g, "__oldColor", {
		configurable: true,
		value: oldColor,
	});
	Object.defineProperty(g, "__oldCss", { configurable: true, value: oldCss });
	const { fetch, Response } = globalThis;
	Object.defineProperty(g, "__http", {
		configurable: true,
		value: { http, https, zlib, fetch, Response },
	});
};

// Which jsdom the project has, where one version writes something another does not. None: as the newest does.
export const jsdomVersion = (jest = false): number | undefined => {
	const at = createRequire(`${process.cwd()}/x.js`);
	// The project's own, or the one its Jest environment brings along.
	// Under Jest the environment's jsdom is the page, whatever else the project has for itself.
	for (const by of jest
		? ["jest-environment-jsdom", "@jest/environment-jsdom-abstract", ""]
		: ["", "jest-environment-jsdom", "@jest/environment-jsdom-abstract"])
		try {
			const from = by ? createRequire(at.resolve(`${by}/package.json`)) : at;
			return parseInt(from("jsdom/package.json").version, 10);
		} catch {}
};
