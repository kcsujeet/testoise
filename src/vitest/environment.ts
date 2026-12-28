// A Vitest environment that holds our page instead of jsdom's.
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { edit, editable, restartable } from "../dom/edits.js";
import { jsdomVersion, lendHttp, ownPerf, PageFile } from "../host.js";

// Not `new URL(…, import.meta.url)`: Vite takes that for a picture or a style sheet and rewrites it.
const self = fileURLToPath(import.meta.url),
	file = path.join(path.dirname(self), "../dom/page.js"),
	code = fs.readFileSync(file, "utf8");
let cachedData: any;

const settle = (g: any, o: any) => {
	g.__clockLater = true;
	g.__nodeToo = true;
	// A test file's own options (`@vitest-environment-options`) come under this environment's name. `start` opens the page with them.
	g.__asked = o[self] ?? o.jsdom ?? o.happyDOM ?? o;
	g.__url = g.__asked.url ?? "http://localhost:3000";
	g.__report = console.error.bind(console);
	g.__realTime = !!o.testoise?.realTime;
	lendHttp(g);
	g.__jsdom = jsdomVersion();
};
// jsdom has no ARIA properties: a framework that asks `"ariaLabel" in element` writes the attribute by that name there.
const withoutAria = (g: any) => {
	for (
		let p = g.Element?.prototype;
		p && p !== Object.prototype;
		p = Object.getPrototypeOf(p)
	)
		for (const k of Object.getOwnPropertyNames(p))
			if (k === "role" || /^aria[A-Z]/.test(k)) delete p[k];
};
// As with Vitest's own pages: an error nobody handles fails the run.
const watchErrors = (g: any) => {
	let handled = 0;
	const { addEventListener: add, removeEventListener: remove } = g;
	add.call(g, "error", (e: any) => {
		if (handled || e.error == null || e.defaultPrevented) return;
		e.preventDefault();
		process.emit("uncaughtException", e.error);
	});
	g.addEventListener = function (this: any, ...a: any[]) {
		if (a[0] === "error") handled++;
		return add.apply(this ?? g, a);
	};
	g.removeEventListener = function (this: any, ...a: any[]) {
		if (a[0] === "error" && handled) handled--;
		return remove.apply(this ?? g, a);
	};
};

// The small edits to installed packages, made as Node loads them.
const shared = process as any,
	LOADED = Symbol.for("testoise.loaded"); // the files of installed packages so far, for `start`
let hooked = false;
const editPackages = (speedEdits: boolean) => {
	const { registerHooks } = Module as any; // Node 22.15 and later
	if (hooked || !registerHooks) return;
	hooked = true;
	registerHooks({
		load(url: string, context: any, next: any) {
			const loaded = next(url, context);
			if (url.includes("/node_modules/")) (shared[LOADED] ??= []).push(url);
			// Vue's test utilities refuse to be told twice to unmount after each test: each file may tell them.
			if (/\/@vue\/test-utils\//.test(url)) {
				const text = String(loaded.source ?? "");
				return text.includes("function disableAutoUnmount(")
					? {
							...loaded,
							source: `${text}\n;(process[Symbol.for("testoise.restart")] ??= new Set()).add(disableAutoUnmount);`,
						}
					: loaded;
			}
			if (
				!/^file:.*\/(react|react-dom|scheduler|@emotion)\//.test(url) &&
				!(speedEdits && url.startsWith("file:") && editable(url))
			)
				return loaded;
			const from = fileURLToPath(url),
				before = (loaded.source ?? fs.readFileSync(from)).toString();
			let source = restartable(from, before);
			// `start` runs these at each file.
			if (source !== before)
				source +=
					'\n;(process[Symbol.for("testoise.restart")] ??= new Set()).add(exports.__restart);';
			if (speedEdits) source = edit(from, source);
			return source === before ? loaded : { ...loaded, source };
		},
	});
};

const own = Object.getOwnPropertyNames(globalThis),
	notLent =
		/^(globalThis|global|self|window|navigator|localStorage|sessionStorage|Event|EventTarget|CustomEvent|Storage|__.*)$/;

export default {
	name: "testoise",
	viteEnvironment: "client",
	// One page for the worker, put on its own globals.
	async setup(g: any, o: any) {
		const had = new Map(
			Object.getOwnPropertyNames(g).map((k) => [
				k,
				Object.getOwnPropertyDescriptor(g, k)!,
			]),
		);
		editPackages(o.testoise?.speedEdits !== false);
		const performance = ownPerf();
		for (const k of [
			"navigator",
			"localStorage",
			"sessionStorage",
			"performance",
			"Event",
			"EventTarget",
			"CustomEvent",
			"Storage",
		])
			delete g[k];
		g.performance = performance;
		g.File = PageFile;
		settle(g, o);
		g.__shared = true;
		new vm.Script(code, { filename: file }).runInThisContext();
		if (o.testoise?.was === "jsdom") withoutAria(g);
		watchErrors(g);
		return {
			async teardown() {
				for (const k of Object.getOwnPropertyNames(g))
					if (!had.has(k))
						try {
							delete g[k];
						} catch {}
				for (const [k, d] of had)
					try {
						Object.defineProperty(g, k, d);
					} catch {}
			},
		};
	},
	// A page of its own for each file (`keepPackages: false` with a `vm` pool).
	async setupVM(o: any) {
		const c = vm.createContext(vm.constants.DONT_CONTEXTIFY ?? {}),
			bare = new Set(
				vm.runInContext("Object.getOwnPropertyNames(globalThis)", c),
			);
		for (const k of own)
			if (!bare.has(k) && !notLent.test(k))
				Object.defineProperty(c, k, {
					value: (globalThis as any)[k],
					configurable: true,
					writable: true,
					enumerable: true,
				});
		const g: any = vm.runInContext("globalThis", c);
		g.global = g;
		g.console = { ...console };
		g.performance = ownPerf();
		g.File = PageFile;
		settle(g, o);
		const script = new vm.Script(code, { filename: file, cachedData });
		script.runInContext(c);
		cachedData ??= script.createCachedData();
		g.__open(g.__asked);
		if (o.testoise?.was === "jsdom") withoutAria(g);
		watchErrors(g);
		return { getVmContext: () => c, teardown() {} };
	},
};
