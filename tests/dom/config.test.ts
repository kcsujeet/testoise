import { expect, it } from "bun:test";
import { withTestoiseDom } from "../../src/jest/config.js";
import { withTestoiseDom as forVitest } from "../../src/vitest/config.js";

it("replaces only the environment and the runtime", () => {
	const config = {
		rootDir: "/x",
		testEnvironment: "jsdom",
		testEnvironmentOptions: { url: "http://a.test/" },
	};
	expect(withTestoiseDom(config)).toEqual({
		rootDir: "/x",
		testEnvironment: expect.stringMatching(/environment\.cjs$/),
		testEnvironmentOptions: { url: "http://a.test/" },
		runtime: expect.stringMatching(/runtime\.cjs$/),
	});
});

it("keeps a project's own environment", () => {
	const { testEnvironmentOptions } = withTestoiseDom({
		testEnvironment: "<rootDir>/environment.cjs",
		testEnvironmentOptions: { a: 1 },
	});
	expect(testEnvironmentOptions).toEqual({
		a: 1,
		projectEnvironment: "<rootDir>/environment.cjs",
	});
});

it("changes nothing the second time", () => {
	const once = withTestoiseDom({
		testEnvironment: "<rootDir>/environment.cjs",
	});
	expect(withTestoiseDom(once)).toEqual(once);
});

it("gives Vitest the page and keeps the rest of its config", () => {
	const config = forVitest({
		plugins: ["mine"],
		test: {
			environment: "jsdom",
			environmentOptions: { jsdom: { url: "http://a.test/" } },
			setupFiles: "./setup.ts",
			pool: "vmThreads",
			vmMemoryLimit: "300MB",
			globals: true,
		},
	});
	expect<unknown>(config).toEqual({
		plugins: ["mine", expect.objectContaining({ name: "testoise" })],
		test: {
			environment: expect.stringMatching(/environment\.js$/),
			environmentOptions: {
				jsdom: { url: "http://a.test/" },
				testoise: { was: "jsdom" },
			},
			setupFiles: [expect.stringMatching(/start\.js$/), "./setup.ts"],
			pool: "threads",
			isolate: false,
			globals: true,
		},
	});
	expect(forVitest(config)).toBe(config);
});

it("leaves Vitest's isolation alone when packages are not kept", () => {
	const { test } = forVitest(
		{ test: { pool: "vmForks" } },
		{ keepPackages: false },
	);
	expect(test).toMatchObject({ pool: "vmForks" });
	expect(test).not.toHaveProperty("isolate");
});

it("leaves a real browser alone and refuses an environment of your own", () => {
	const browser = { test: { browser: { enabled: true } } };
	expect(forVitest(browser)).toBe(browser);
	expect(() => forVitest({ test: { environment: "./mine.ts" } })).toThrow(
		"is your own",
	);
});
