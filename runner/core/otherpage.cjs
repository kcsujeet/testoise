// --page jsdom or happy-dom: the project's own one in place of our page. One window, made as the program starts, in the process the copies are made from: every copy has it
// ready, and putting a copy's memory back after a file gives the next file a new one. The timers, performance and console stay the engine's own.
const KEPT = [
	"performance",
	"setTimeout",
	"clearTimeout",
	"setInterval",
	"clearInterval",
	"setImmediate",
	"clearImmediate",
	"queueMicrotask",
	"console",
	"undefined",
];
const SELF = ["window", "self", "top", "parent"];
module.exports = (R) => {
	const g = globalThis,
		proc = process,
		{ createRequire } = require("node:module"),
		project = createRequire(R.root + "/x.js");
	const {
		url = "http://localhost/",
		html = "<!DOCTYPE html>",
		userAgent,
	} = R.config.testEnvironmentOptions ?? {};
	// What the window itself prints goes where the file's console does, as in Jest.
	const later = Object.fromEntries(
		[
			"assert",
			"debug",
			"dir",
			"error",
			"group",
			"groupCollapsed",
			"groupEnd",
			"info",
			"log",
			"table",
			"trace",
			"warn",
			"count",
			"countReset",
			"time",
			"timeEnd",
			"timeLog",
		].map((k) => [k, (...a) => g.console[k]?.(...a)]),
	);
	let window;
	if (proc.env.TESTOISE_PAGE === "jsdom") {
		let from = project;
		try {
			from = createRequire(project.resolve("jest-environment-jsdom"));
		} catch {}
		const { JSDOM, VirtualConsole } = from("jsdom"),
			virtualConsole = new VirtualConsole();
		(virtualConsole.forwardTo ?? virtualConsole.sendTo).call(
			virtualConsole,
			later,
		);
		window = new JSDOM(html, {
			url,
			userAgent,
			pretendToBeVisual: true,
			virtualConsole,
		}).window;
	} else
		window = new (project("happy-dom").GlobalWindow)({
			url,
			console: later,
			settings: { errorCapture: "disabled" },
		}); // loaded from disk: it does not compile into the program
	// A window says `load` a moment after it is made: before the copies are, or it would arrive in the middle of some file's tests.
	if (window.document.readyState !== "complete")
		R.ready = new Promise((done) =>
			window.addEventListener("load", done, { once: true }),
		);
	const before = new Map(
		Object.getOwnPropertyNames(g).map((k) => [
			k,
			Object.getOwnPropertyDescriptor(g, k),
		]),
	);
	const language = new Set(
		require("node:vm").runInNewContext(
			"Object.getOwnPropertyNames(globalThis)",
		),
	);
	const put = (k, d) => {
		try {
			Object.defineProperty(g, k, {
				configurable: true,
				enumerable: true,
				...d,
			});
		} catch {}
	};
	for (const k of [
		...Object.getOwnPropertyNames(window),
		"addEventListener",
		"removeEventListener",
		"dispatchEvent",
	]) {
		if (
			language.has(k) ||
			KEPT.includes(k) ||
			SELF.includes(k) ||
			k.startsWith("_")
		)
			continue;
		const value = window[k];
		// The window's methods refuse to be called on any other object, and a call by name is one on the global object.
		if (typeof value === "function" && /^[a-z]/.test(k))
			put(k, { writable: true, value: value.bind(window) });
		else
			put(k, {
				get: () => window[k],
				set: Object.getOwnPropertyDescriptor(window, k)?.set
					? (v) => {
							window[k] = v;
						}
					: (v) => put(k, { writable: true, value: v }),
			});
	}
	for (const s of Object.getOwnPropertySymbols(window))
		put(s, Object.getOwnPropertyDescriptor(window, s));
	for (const k of SELF) put(k, { writable: true, value: g });
	Object.defineProperty(window.document, "defaultView", {
		configurable: true,
		get: () => g,
	});
	// What the runner asks of our page: here there is nothing to note or to wipe.
	const none = () => {},
		empty = () => [];
	Object.assign(g, {
		__fresh: none,
		__freshLanguage: none,
		__open: none,
		__startClock: none,
		__onTouch: none,
		__putFrom: none,
		__put: empty,
		__added: empty,
		__left: empty,
		__marks: () => 0,
		__sizes: () => 0,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	// For a test file that asks for plain Node. (A project's environment that takes "Node's" names gets the window's: Bun's own would not work with its File.)
	R.lentNames = [...before.keys()];
	R.outer = () => none;
	R.nodeOwn = () => {
		for (const [k, d] of before)
			if (k === "URL" || k === "AbortController")
				Object.defineProperty(g, k, d);
	};
};
