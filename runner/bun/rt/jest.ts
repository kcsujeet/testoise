// What a project written for Jest expects of `jest` and `expect` and Bun does otherwise. In the program and in the
// `bun test` the runner starts, when the project is from Jest (TESTOISE_JEST).
import type * as bun from "bun:test";

// The globals Bun's faked timers put functions of their own on.
const TIMERS = [
	"setTimeout",
	"clearTimeout",
	"setInterval",
	"clearInterval",
	"requestAnimationFrame",
];
const timers = () => TIMERS.map((name) => (globalThis as any)[name]);

const install = () => {
	const B = import.meta.require(["bun", "test"].join(":")) as typeof bun;
	const jest = B.jest as any,
		vi = B.vi as any;

	// Jest's `restoreAllMocks` puts back what was spied on and leaves the mock functions as they are: a test (or a mock's
	// factory) that still holds one goes on calling it. Bun's empties them too.
	const spied: (() => void)[] = [];
	for (const api of [jest, vi]) {
		const spy = api.spyOn;
		api.spyOn = (object: any, key: PropertyKey, ...access: unknown[]) => {
			const own = Object.getOwnPropertyDescriptor(object, key),
				was = access.length ? undefined : object[key],
				made = spy.call(api, object, key, ...access);
			if (made !== was)
				spied.push(() => {
					if (own) Object.defineProperty(object, key, own);
					else delete object[key];
				});
			return made;
		};
	}
	const replaced = new Set<() => void>();
	jest.replaceProperty ??= (object: any, key: PropertyKey, value: unknown) => {
		const before = object[key],
			restore = () => {
				object[key] = before;
				replaced.delete(restore);
			},
			handle = {
				replaceValue: (next: unknown) => ((object[key] = next), handle),
				restore,
			};
		replaced.add(restore);
		object[key] = value;
		return handle;
	};
	// Bun's own answer: `__fakeClock` is set by testoise's page alone, and a project may run without it.
	const faked = () => jest.isFakeTimers();
	const restoreAll = () => {
		for (const back of spied.splice(0).reverse()) back();
		for (const back of [...replaced].reverse()) back();
	};

	// Jest's faked timers bring a `Date` of their own, which starts where the one in place stands; a library that had put
	// another `Date` there (MockDate) is back once the timers are real. Its `clearAllTimers` also puts the faked clock back
	// to where it started.
	const Own = Date,
		{ useFakeTimers, useRealTimers, clearAllTimers } = jest;
	let covered: DateConstructor | null = null,
		options: any,
		started = 0,
		installed: unknown[] = [];
	jest.useFakeTimers = (given?: any) => {
		options = given;
		const at = given?.now ?? Date.now();
		started = Number(at);
		if (globalThis.Date !== Own) {
			covered = Date;
			globalThis.Date = Own;
		}
		useFakeTimers.call(jest, given);
		B.setSystemTime(at);
		installed = timers();
		return jest;
	};
	jest.useRealTimers = () => {
		useRealTimers.call(jest);
		if (covered) globalThis.Date = covered;
		covered = null;
		return jest;
	};
	jest.clearAllTimers = () => {
		if (!faked()) clearAllTimers.call(jest);
		else if (timers().some((timer, i) => timer !== installed[i])) {
			// A test has its own function on one (a spy on `setTimeout`, say): faking them anew would take it off. So the
			// timers are dropped and the date put back, and `performance.now` goes on from where it is.
			clearAllTimers.call(jest);
			B.setSystemTime(started);
		} else {
			const began = Date.now() - performance.now();
			useFakeTimers.call(jest, options);
			B.setSystemTime(began);
			installed = timers();
		}
		return jest;
	};

	// Jest only warns when timers are moved while none are faked; Bun throws.
	for (const name of Object.keys(jest).filter((k) =>
		/^(run|advance)/.test(k),
	)) {
		const move = jest[name];
		jest[name] = (...a: unknown[]) => {
			if (faked()) return move.apply(jest, a);
			console.warn(
				`jest.${name}() was called but the timers are not faked. Call jest.useFakeTimers() first.`,
			);
			return name.endsWith("Async") ? Promise.resolve(jest) : jest;
		};
	}

	// Jest holds two errors equal by their messages alone.
	// (Bun has it; its types do not say so.)
	(
		B.expect as unknown as {
			addEqualityTesters(
				testers: ((a: unknown, b: unknown) => unknown)[],
			): void;
		}
	).addEqualityTesters([
		(a, b) =>
			a instanceof Error && b instanceof Error
				? a.message === b.message
				: undefined,
	]);

	// jsdom has no `Request`, and what a test under it has in its place keeps a relative address as it was given (a mock of
	// `fetch` compares it so). Bun's refuses one.
	const Native = globalThis.Request;
	if (Native)
		globalThis.Request = new Proxy(Native, {
			construct(target, [input, init], made) {
				const relative = typeof input === "string" && !URL.canParse(input);
				const request = Reflect.construct(
					target,
					[
						relative
							? new URL(input, globalThis.location?.href ?? "http://localhost/")
							: input,
						init,
					],
					made,
				);
				if (relative) Object.defineProperty(request, "url", { value: input });
				return request;
			},
		});

	return restoreAll;
};

// Puts back what was spied on and replaced, leaving the mocks as they are. Null in a project not from Jest.
export const restoreJest = process.env.TESTOISE_JEST ? install() : null;
