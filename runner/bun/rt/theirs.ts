// Loaded by the `bun test` that runs the files the program can't hold: what Jest has and Bun lacks.
import * as bun from "bun:test";
import { restoreJest } from "./jest";

// Jest's are on the global object, where a library looks for them (a lint rule's tester, say): without them it runs its
// cases at once and the file reports no test at all.
for (const n of ["describe", "it", "test", "expect", "beforeAll", "afterAll", "beforeEach", "afterEach"])
	(globalThis as any)[n] ??= (bun as any)[n];
const { jest } = bun;

// (A project from Jest: `jest`'s own differences, as in the program.)
if (restoreJest) (jest as any).restoreAllMocks = (bun.vi as any).restoreAllMocks = restoreJest;

// Modules asked for inside `fn` are loaded anew, and forgotten after.
(jest as any).isolateModules ??= (fn: () => void) => {
	const own = () =>
		Object.keys(require.cache).filter((k) => !k.includes("/node_modules/"));
	const kept = own().map((k) => [k, require.cache[k]] as const);
	for (const [k] of kept) delete require.cache[k];
	try {
		fn();
	} finally {
		for (const k of own()) delete require.cache[k];
		for (const [k, m] of kept) require.cache[k] = m;
	}
};
