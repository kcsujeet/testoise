import { expect, it } from "bun:test";
import { testoiseDom } from "../../src/vitest/plugin.js";

const given = (test: any, options?: Parameters<typeof testoiseDom>[0]) => {
	const config = { test };
	testoiseDom(options).config(config);
	return config.test;
};

it("gives Vitest the DOM and keeps the rest of its config", () => {
	const test = given({
		environment: "jsdom",
		environmentOptions: { jsdom: { url: "http://a.test/" } },
		setupFiles: "./setup.ts",
		pool: "vmThreads",
		vmMemoryLimit: "300MB",
		globals: true,
	});
	const wanted = {
		environment: expect.stringMatching(/environment\.js$/),
		environmentOptions: {
			jsdom: { url: "http://a.test/" },
			testoise: { was: "jsdom" },
		},
		setupFiles: [expect.stringMatching(/start\.js$/), "./setup.ts"],
		pool: "threads",
		isolate: false,
		globals: true,
	};
	expect(test).toEqual(wanted);
	expect(given(test)).toEqual(wanted);
});

it("works in a config that says nothing about tests", () => {
	const config: { test?: any } = {};
	testoiseDom().config(config);
	expect(config.test).toMatchObject({ pool: "forks", isolate: false });
});

it("leaves Vitest's isolation alone when packages are not kept", () => {
	const test = given({ pool: "vmForks" }, { keepPackages: false });
	expect(test).toMatchObject({ pool: "vmForks" });
	expect(test).not.toHaveProperty("isolate");
});

it("leaves a real browser alone and refuses an environment of your own", () => {
	expect(given({ browser: { enabled: true } })).toEqual({
		browser: { enabled: true },
	});
	expect(() => given({ environment: "./mine.ts" })).toThrow("is your own");
});
