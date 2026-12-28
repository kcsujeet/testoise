// Puts our page into `bun test`, in the place of happy-dom or jsdom. Runs from a preload, before anything else loads.

import { numberOfDFGCompiles } from "bun:jsc";
import { jest, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { edit } from "../dom/edits.js";
import { jsdomVersion, lendHttp, ownPerf } from "../host.js";

export type PageOptions = {
	/** The page's address. */
	url?: string;
	userAgent?: string;
	/** `false`: React and Emotion run exactly as published. */
	speedEdits?: boolean;
	/** `true`: timers take their full time. */
	realTime?: boolean;
};

const REPLACED = [
	"navigator",
	"localStorage",
	"sessionStorage",
	"performance",
	"Event",
	"EventTarget",
	"CustomEvent",
	"Storage",
];

/** Gives `bun test` testoise's page. Call it in a preload file, before your own setup. */
export const startTestoiseDom = (options: PageOptions = {}) => {
	const g = globalThis as any;
	if (g.__minidom) return;
	const performance = ownPerf(),
		began = Date.now() - performance.now();
	for (const k of REPLACED) Reflect.deleteProperty(g, k);
	Object.assign(g, {
		performance,
		__nodeToo: true,
		// `bun test --aot` forbids changes to the language's own objects. It runs without a JIT, which gives this number.
		__fixedLanguage: numberOfDFGCompiles(() => {}) === 1_000_000,
		__url: options.url ?? "http://localhost:3000/",
		__userAgent: options.userAgent,
		__realTime: !!options.realTime,
		__report: console.error.bind(console),
	});
	lendHttp(g);
	g.__jsdom = jsdomVersion();
	// Bun's fake timers work inside Bun's own setTimeout, so ours steps aside while they are on.
	for (const api of [jest, vi] as any[]) {
		const { useFakeTimers, useRealTimers } = api;
		api.useFakeTimers = (...a: any[]) => {
			g.__fakeClock = true;
			useFakeTimers(...a);
			return api;
		};
		api.useRealTimers = (...a: any[]) => {
			g.__fakeClock = false;
			useRealTimers(...a);
			g.__clockBack?.();
			return api;
		};
	}
	// `setSystemTime`: the date is the test's then, and does not jump along.
	const { now } = Date,
		real = performance.now.bind(performance);
	Object.defineProperty(g, "__timeSet", {
		configurable: true,
		get: () => Math.abs(now() - began - real()) > 1000,
	});
	if (options.speedEdits !== false)
		Bun.plugin({
			name: "testoise",
			setup: (build) => {
				build.onLoad(
					{
						filter: /node_modules\/(react|react-dom|@emotion\/[^/]+)\/.*\.js$/,
					},
					({ path }) => ({
						contents: edit(path, readFileSync(path, "utf8")), // not a promise: a package may be asked for with `require`
						loader: "js",
					}),
				);
			},
		});
	createRequire(import.meta.url)("./page.js");
	// An error in a listener that nobody handles fails the run.
	g.addEventListener("error", (e: any) => {
		if (e.error == null || e.defaultPrevented) return;
		e.preventDefault();
		queueMicrotask(() => {
			throw e.error;
		});
	});
};
