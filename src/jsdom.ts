/** biome-ignore-all lint/suspicious/noExplicitAny: a window holds anything */
// Answers `require("jsdom")` with testoise's page: `new JSDOM(html, options)` gives a window of its own,
// in a `node:vm` context, running the same built page as the test runners do.
// What jsdom has and this does not is refused with an error, never passed over.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { jsdomVersion, lendHttp, lent, ownPerf } from "./host.js";

const here =
	typeof __dirname === "string"
		? __dirname
		: path.dirname(fileURLToPath(import.meta.url));
const NAME = "testoise (standing in for jsdom)";

// A test runner may load this module again for every test (`jest.resetModules`). The compiled page is kept on a
// Node module, which is loaded only once per process.
const KEPT = Symbol.for("testoise.jsdom");
(vm as any)[KEPT] ??= {};
const kept: { script?: vm.Script } = (vm as any)[KEPT];
const compiled = () => {
	if (!kept.script) {
		const file = path.join(here, "dom/page.js");
		kept.script = new vm.Script(fs.readFileSync(file, "utf8"), {
			filename: file,
		});
	}
	return kept.script;
};

// A jsdom window has none of these.
const NOT_IN_JSDOM = new Set([
	"process",
	"Buffer",
	"setImmediate",
	"clearImmediate",
]);
// Node's own, not what the caller's realm has put in their place.
let node: any;
const own = () => (node ??= vm.runInThisContext("globalThis"));

const unsupported = (what: string): never => {
	throw new Error(`${NAME}: ${what} is not supported`);
};

export class VirtualConsole {
	#listeners = new Map<string, ((...a: any[]) => void)[]>();
	on(name: string, fn: (...a: any[]) => void) {
		this.#listeners.set(name, [...(this.#listeners.get(name) ?? []), fn]);
		return this;
	}
	addListener(name: string, fn: (...a: any[]) => void) {
		return this.on(name, fn);
	}
	off(name: string, fn: (...a: any[]) => void) {
		this.#listeners.set(
			name,
			(this.#listeners.get(name) ?? []).filter((f) => f !== fn),
		);
		return this;
	}
	removeListener(name: string, fn: (...a: any[]) => void) {
		return this.off(name, fn);
	}
	removeAllListeners(name?: string) {
		if (name === undefined) this.#listeners.clear();
		else this.#listeners.delete(name);
		return this;
	}
	emit(name: string, ...a: any[]) {
		const all = this.#listeners.get(name);
		if (!all?.length) {
			if (name === "error") throw a[0]; // as an EventEmitter does
			return false;
		}
		for (const fn of all) fn(...a);
		return true;
	}
	forwardTo(
		to: any,
		options: { jsdomErrors?: "none" | string[] | undefined } = {},
	) {
		for (const m of METHODS)
			this.on(m, (...a) => (to[m] ?? to.log)?.call(to, ...a));
		this.on("jsdomError", (e: any) => {
			const only = options.jsdomErrors;
			if (only === "none" || (only && !only.includes(e.type))) return;
			if (/^unhandled.exception$/.test(e.type))
				to.error(e.cause?.stack ?? String(e.cause));
			else to.error(e.message);
		});
		return this;
	}
	sendTo(to: any, options?: { omitJSDOMErrors?: boolean }) {
		return this.forwardTo(to, {
			jsdomErrors: options?.omitJSDOMErrors ? "none" : undefined,
		});
	}
}
const METHODS = [
	"assert",
	"clear",
	"count",
	"countReset",
	"debug",
	"dir",
	"dirxml",
	"error",
	"group",
	"groupCollapsed",
	"groupEnd",
	"info",
	"log",
	"table",
	"time",
	"timeEnd",
	"timeLog",
	"trace",
	"warn",
];

export class CookieJar {
	constructor() {
		unsupported("CookieJar (document.cookie works without it)");
	}
}
export class ResourceLoader {
	constructor() {
		unsupported("ResourceLoader (no file or script is fetched)");
	}
}

export type Options = {
	url?: string;
	referrer?: string;
	contentType?: string;
	runScripts?: "dangerously" | "outside-only";
	pretendToBeVisual?: boolean;
	beforeParse?: (window: any) => void;
	virtualConsole?: VirtualConsole;
	userAgent?: string;
};
const OPTIONS = new Set([
	"url",
	"referrer",
	"contentType",
	"runScripts",
	"pretendToBeVisual",
	"beforeParse",
	"virtualConsole",
	"userAgent",
	"includeNodeLocations", // only `false`
]);

// Timers the caller's realm has, looked up when asked for: jsdom's window timers are the caller's too, so that a
// runner's fake timers reach them. A window hands out numbers, and `close()` stops what it has asked for.
const timers = (w: any) => {
	const running = new Map<number, [(h: any) => void, any]>();
	let last = 0;
	const make = (
		set: "setTimeout" | "setInterval",
		clear: "clearTimeout" | "clearInterval",
	) => {
		w[set] = (fn: any, ms?: number, ...a: any[]) => {
			const id = ++last;
			const g = globalThis as any;
			const h = g[set](() => {
				if (set === "setTimeout") running.delete(id);
				try {
					if (typeof fn === "function") fn.apply(w, a);
					else w.eval(String(fn));
				} catch (error) {
					w.__reportError(error);
				}
			}, ms);
			running.set(id, [(x) => (globalThis as any)[clear](x), h]);
			return id;
		};
		w[clear] = (id: any) => {
			const t = running.get(id);
			if (!t) return;
			running.delete(id);
			t[0](t[1]);
		};
	};
	make("setTimeout", "clearTimeout");
	make("setInterval", "clearInterval");
	return () => {
		for (const [stop, h] of running.values()) stop(h);
		running.clear();
	};
};

// A style answers to about three thousand names. The first window works them out, the others get the same table.
const styleTable = {
	made: undefined as PropertyDescriptorMap | undefined,
	make(names: [string, string][]) {
		const table: PropertyDescriptorMap = {};
		for (const [name, key] of names)
			table[name] = {
				configurable: true,
				enumerable: true,
				get(this: any) {
					return this.getPropertyValue(key);
				},
				set(this: any, v) {
					this._set(key, v);
				},
			};
		styleTable.made = table;
		return table;
	},
};

const makeWindow = (o: Options) => {
	const c = vm.createContext(vm.constants.DONT_CONTEXTIFY ?? {});
	const g: any = vm.runInContext("globalThis", c);
	const from = own();
	for (const k of lent)
		if (!NOT_IN_JSDOM.has(k))
			Object.defineProperty(g, k, {
				value: from[k],
				configurable: true,
				writable: true,
				enumerable: true,
			});
	g.performance = ownPerf(); // the page puts its own clock on it
	// Only for the page while it loads.
	g.process = from.process;
	g.global = g;
	g.__clockLater = true; // the page's quick clock stays off: the caller's timers are used
	g.__jsdom = jsdomVersion();
	g.__url = o.url ?? "about:blank";
	g.__userAgent = o.userAgent;
	g.__noScripts = o.runScripts !== "dangerously";
	g.__cascade = true; // jsdom's computed style reads <style> elements
	lendHttp(g);
	const vc =
		o.virtualConsole ?? new VirtualConsole().forwardTo(globalThis.console);
	g.__report = (e: any) => vc.emit("jsdomError", e);
	const console: any = {};
	for (const m of METHODS) console[m] = (...a: any[]) => vc.emit(m, ...a);
	g.console = console;
	g.__styleTable = styleTable;
	compiled().runInContext(c);
	delete g.__styleTable;
	delete g.process;
	delete g.global;
	return { context: c, window: g };
};

const FRAME = 1000 / 60;
const visual = (w: any, on: boolean) => {
	const d = w.document;
	if (!on) {
		delete w.requestAnimationFrame;
		delete w.cancelAnimationFrame;
		Object.defineProperty(d, "visibilityState", {
			configurable: true,
			get: () => "prerender",
		});
		Object.defineProperty(d, "hidden", {
			configurable: true,
			get: () => true,
		});
		return;
	}
	const begun = performance.now();
	w.requestAnimationFrame = (f: any) =>
		w.setTimeout(() => f(performance.now() - begun), FRAME);
	w.cancelAnimationFrame = (id: any) => w.clearTimeout(id);
};

export class JSDOM {
	#window: any;
	#context: vm.Context;
	#doctype: string;
	#options: Options;
	#virtualConsole: VirtualConsole;
	constructor(input: unknown = "", options: Options = {}) {
		for (const k of Object.keys(options))
			if (!OPTIONS.has(k)) unsupported(`the option "${k}"`);
		if ((options as any).includeNodeLocations)
			unsupported("includeNodeLocations (and nodeLocation)");
		const type = options.contentType ?? "text/html";
		if (type.split(";")[0] !== "text/html")
			unsupported(`the content type "${type}" (only text/html)`);
		const { runScripts } = options;
		if (
			runScripts !== undefined &&
			runScripts !== "dangerously" &&
			runScripts !== "outside-only"
		)
			throw new RangeError(
				`runScripts must be undefined, "dangerously", or "outside-only"`,
			);
		const html = input === undefined ? "" : String(input);
		const url = new URL(options.url ?? "about:blank").href;
		const referrer =
			options.referrer === undefined ? "" : new URL(options.referrer).href;
		const vc =
			options.virtualConsole ??
			new VirtualConsole().forwardTo(globalThis.console);
		this.#virtualConsole = vc;
		this.#options = options;
		const made = makeWindow({ ...options, url, virtualConsole: vc });
		const w = made.window;
		this.#window = w;
		this.#context = made.context;
		const stopTimers = timers(w);
		visual(w, !!options.pretendToBeVisual);
		const close = w.close;
		w.close = () => {
			stopTimers();
			close();
		};
		const d = w.document;
		let state = "loading";
		Object.defineProperty(d, "readyState", {
			configurable: true,
			get: () => state,
		});
		d.referrer = referrer;
		this.#doctype = /^\s*(<!--[\s\S]*?-->\s*)*<!doctype\s+html[^>]*>/i.test(
			html,
		)
			? "<!DOCTYPE html>"
			: "";
		if (runScripts === undefined) w.eval = undefined;
		options.beforeParse?.(w);
		w.__load(html, runScripts === "dangerously");
		Promise.resolve()
			.then(() => {
				state = "interactive";
				d.dispatchEvent(new w.Event("readystatechange"));
				d.dispatchEvent(new w.Event("DOMContentLoaded", { bubbles: true }));
			})
			.then(() => {
				state = "complete";
				d.dispatchEvent(new w.Event("readystatechange"));
				w.dispatchEvent(new w.Event("load"));
			});
	}
	get window() {
		return this.#window;
	}
	get virtualConsole() {
		return this.#virtualConsole;
	}
	get cookieJar(): never {
		return unsupported("cookieJar");
	}
	serialize() {
		return this.#doctype + this.#window.document.documentElement.outerHTML;
	}
	nodeLocation(): never {
		return unsupported("nodeLocation");
	}
	reconfigure(settings: { url?: string; windowTop?: unknown }) {
		if ("windowTop" in settings) unsupported("reconfigure({ windowTop })");
		this.#window.jsdom.reconfigure(settings);
	}
	getInternalVMContext() {
		if (!this.#options.runScripts)
			throw new TypeError(
				"This jsdom was not configured to allow script running. Use the runScripts option during creation.",
			);
		return this.#context;
	}
	static fragment(html = "") {
		const k = kept as any;
		k.fragments ??= makeWindow({}).window;
		const t = k.fragments.document.createElement("template");
		t.innerHTML = String(html);
		return t.content;
	}
	static fromURL(): never {
		return unsupported("JSDOM.fromURL");
	}
	static async fromFile(file: string, options: Options = {}) {
		return new JSDOM(await fs.promises.readFile(file, "utf8"), {
			url: `file://${path.resolve(file)}`,
			...options,
		});
	}
}

export default { JSDOM, VirtualConsole, CookieJar, ResourceLoader };
