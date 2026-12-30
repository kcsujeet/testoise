// Finds out what a test looks at: what it passes to `expect`, what its `screen` queries return, and what it clicks or types in.

type Fn = (this: unknown, ...args: unknown[]) => unknown;
export interface Expect {
	(value: unknown): object;
	getState(): { testPath?: string; currentTestName?: string };
	assertions(count: number): void;
}
export interface Chai {
	Assertion: { prototype: object };
	util: { flag(target: unknown, name: string): unknown };
}

const MATCHER = /^to[A-Z]/;

/** Calls `saw` with the value of each assertion, and with what it is compared to. The returned function has to run before each test: setup files add matchers. */
export const watchExpect = (
	runner: { expect: Expect; chai?: Chai },
	saw: (value: unknown, others: unknown[]) => void,
): (() => void) => {
	const done = new WeakSet<object>();
	let inside = false;
	/** A matcher can call other matchers. Only the test's own call counts. */
	const wrap = (
		matcher: Fn,
		valueIn: (self: unknown, args: unknown[]) => unknown,
		first: number,
	) => {
		const wrapped: Fn = function (...args) {
			if (inside) return Reflect.apply(matcher, this, args);
			inside = true;
			try {
				saw(valueIn(this, args), args.slice(first));
				// (Not `matcher.apply`: what `expect.extend` adds in Bun does not have it.)
				return Reflect.apply(matcher, this, args);
			} finally {
				inside = false;
			}
		};
		// (Jest marks its own matchers with a symbol.)
		for (const key of Object.getOwnPropertySymbols(matcher))
			Object.defineProperty(
				wrapped,
				key,
				Object.getOwnPropertyDescriptor(matcher, key) as PropertyDescriptor,
			);
		done.add(wrapped);
		return wrapped;
	};
	const wrapAll = (
		matchers: object,
		valueIn: (self: unknown, args: unknown[]) => unknown,
		all = false,
	) => {
		for (const name of Object.getOwnPropertyNames(matchers)) {
			const found = Object.getOwnPropertyDescriptor(matchers, name);
			if (typeof found?.value !== "function" || done.has(found.value)) continue;
			if (all || MATCHER.test(name))
				(matchers as Record<string, Fn>)[name] = wrap(
					found.value,
					valueIn,
					all ? 1 : 0,
				);
		}
	};

	const { chai, expect } = runner;
	if (chai)
		return () =>
			wrapAll(chai.Assertion.prototype, (self) =>
				chai.util.flag(self, "object"),
			);

	const jest = (globalThis as Record<symbol, { matchers: object } | undefined>)[
		Symbol.for("$$jest-matchers-object")
	];
	if (jest) return () => wrapAll(jest.matchers, (_, args) => args[0], true);

	// Bun keeps the value to itself, but passes it to the function given to `toSatisfy`.
	const matchers = Object.getPrototypeOf(expect(undefined)) as Record<
		string,
		Fn
	>;
	const satisfy = matchers.toSatisfy as Fn;
	const valueIn = (self: unknown) => {
		let value: unknown;
		try {
			satisfy.call(self, (given: unknown) => {
				value = given;
				return true;
			});
		} catch {
			// (After `.not` it throws.)
		}
		return value;
	};
	// That call counts as an assertion too.
	const assertions = expect.assertions;
	expect.assertions = (count) => assertions.call(expect, count * 2);
	return () => wrapAll(matchers, valueIn);
};

/** Calls `saw` with what each `screen` query returns. */
export const watchScreen = (
	screen: Record<string, unknown>,
	saw: (value: unknown) => void,
) => {
	for (const [name, query] of Object.entries(screen)) {
		if (typeof query !== "function" || !/^(get|query|find)/.test(name))
			continue;
		const see = (value: unknown) => {
			saw(value);
			return value;
		};
		screen[name] = (...args: unknown[]) => {
			const result = query(...args);
			return result instanceof Promise ? result.then(see) : see(result);
		};
	}
};

/** Calls `saw` with the element each event goes to. (Not focus: a dialog takes it by itself when it opens.) */
export const watchEvents = (saw: (value: unknown) => void) => {
	for (const type of [
		"click",
		"dblclick",
		"contextmenu",
		"mousedown",
		"mouseup",
		"mouseover",
		"pointerdown",
		"touchstart",
		"wheel",
		"scroll",
		"input",
		"change",
		"keydown",
		"keyup",
		"paste",
		"dragstart",
		"dragover",
		"drop",
		"submit",
	])
		document.addEventListener(type, (event) => saw(event.target), true);
};
