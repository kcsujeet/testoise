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
	/** `true`: speed edits to React, Emotion and other packages as they load. Off unless asked for. */
	speedEdits?: boolean;
	/** `true`: timers take their full time. */
	realTime?: boolean;
};

// Bun's own, which stay real while its clock is faked.
const later = { setTimeout, clearTimeout, setImmediate };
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

// `shouldAdvanceTime`: a faked clock that goes on by itself, `ms` at a time. As the page's own clock (dom/clock.ts) it goes on
// once nothing has been left to do for QUIET turns of the loop, and not only after that time; at most MOST ms ahead in all.
const QUIET = 12,
	MOST = 5000;
let stopSteps = () => {};
const steps = (ms: number, go: (ms: number) => void) => {
	let quiet = 0,
		ahead = 0,
		on = true,
		timer: any;
	const step = () => {
		quiet = 0;
		later.clearTimeout(timer);
		timer = later.setTimeout(step, ms);
		go(ms);
	};
	const look = () => {
		if (!on) return;
		if ((globalThis as any).__waits?.()) quiet = 0;
		else if (++quiet >= QUIET && ahead < MOST) {
			ahead += ms;
			step();
		}
		if (ahead < MOST) later.setImmediate(look);
	};
	timer = later.setTimeout(step, ms);
	later.setImmediate(look);
	return () => {
		on = false;
		later.clearTimeout(timer);
	};
};

/** Gives `bun test` testoise's page. Call it in a preload file, before your own setup. */
export const startTestoiseDom = (options: PageOptions = {}) => {
	const g = globalThis as any;
	if (g.__minidom) return;
	const performance = ownPerf(),
		began = Date.now() - performance.now(),
		said = console.error;
	for (const k of REPLACED) Reflect.deleteProperty(g, k);
	// `--isolate` and `--parallel` give each test file a realm of its own, and what the optimising JIT made is thrown away
	// with it: code runs 100 times longer before it is compiled. A hot loop still gets there.
	(Bun.unsafe as any).setJITPolicy?.(100);
	Object.assign(g, {
		performance,
		__nodeToo: true,
		// Set by testoise runner, for its program and for the `bun test` it starts itself (dom/clock.ts).
		__turnTimers: !!process.env.TESTOISE_TURN_TIMERS,
		// `bun test --aot` forbids changes to the language's own objects. It runs without a JIT, which gives this number.
		__fixedLanguage: numberOfDFGCompiles(() => {}) === 1_000_000,
		__url: options.url ?? "http://localhost:3000/",
		__userAgent: options.userAgent,
		__realTime: !!options.realTime,
		// A test that watches console.error with a spy is told, as in Jest. A function put there otherwise (a guard that fails
		// every test that writes an error) is not: Vitest's jsdom keeps the console it was made with, and which of the two a
		// project comes from is not known here.
		__report: (e: unknown) =>
			(console.error as any).mock ? console.error(e) : said.call(console, e),
	});
	lendHttp(g);
	g.__jsdom = jsdomVersion();
	// Bun's fake timers work inside Bun's own setTimeout, so ours steps aside while they are on.
	const apis: any[] = [jest, vi];
	try {
		// (Under `bun test` a file that imports `vitest` gets another `vi` than one that imports `bun:test`.)
		const other = createRequire(import.meta.url)("vitest").vi;
		if (other && other !== vi) apis.push(other);
	} catch {}
	for (const api of apis) {
		const { useFakeTimers: fake, useRealTimers: unfake } = api;
		api.useFakeTimers = (o?: any, ...a: any[]) => {
			g.__fakeClock = true;
			stopSteps();
			if (o?.shouldAdvanceTime && !options.realTime) {
				const { shouldAdvanceTime, advanceTimeDelta = 20, ...rest } = o;
				fake(rest, ...a);
				stopSteps = steps(advanceTimeDelta, (ms) =>
					api.advanceTimersByTime(ms),
				);
			} else fake(o, ...a);
			return api;
		};
		api.useRealTimers = (...a: any[]) => {
			g.__fakeClock = false;
			stopSteps();
			unfake(...a);
			g.__clockBack?.();
			return api;
		};
	}
	// `setSystemTime`: the date is the test's then, and does not jump along.
	const { now } = Date,
		real = performance.now.bind(performance);
	g.__timeSet = (t = real()) => Math.abs(now() - began - t) > 1000;
	// React measures every component for a browser's profiler wherever there is `console.timeStamp`, with what changed in
	// its props: a good part of a render, for a profiler that is not there. The console Jest gives a test has none.
	Reflect.deleteProperty(console, "timeStamp");
	if (options.speedEdits)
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
