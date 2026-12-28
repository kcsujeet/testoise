/** biome-ignore-all lint/suspicious/noExplicitAny: any is used for type inference */
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import {
	activateContext,
	get as coreGet,
	defineVar,
	popContext,
	pushContext,
	type Registry,
	type TestoiseAPI,
} from "./core.js";

/**
 * A suite wrapper that provides a typed API for lazy variables.
 */
export function testoise<R extends Registry>(
	name: string,
	fn: (api: TestoiseAPI<R>) => void,
) {
	return describe(name, () => {
		beforeEach(() => {
			activateContext();
		});

		const api: TestoiseAPI<R> = {
			def: (name, factory) => def(name as string, factory),
			get: (nameOrToken) => coreGet(nameOrToken as any),
		};

		if (fn.length > 0) {
			(fn as any)(api);
		} else {
			(fn as any)();
		}
	});
}

// Vitest hands a hook its suite last: as the only argument before 4.1, after the fixtures since.
// 4.1 also reads the hook's parameters and refuses a plain one, so none is declared.
const withSuite = (hook: (suite: unknown) => void) =>
	function () {
		// biome-ignore lint/complexity/noArguments: a declared parameter is what Vitest refuses
		hook(arguments[arguments.length - 1]);
	};

export function def<T>(name: string, factory: () => T): string {
	beforeAll(
		withSuite((suite) => {
			pushContext(suite);
			defineVar(name, factory);
		}),
	);

	afterAll(withSuite(popContext));

	beforeEach(() => {
		activateContext();
	});

	return name;
}

export function get<T = any>(name: string): T {
	return coreGet<T>(name);
}
