// A project's own environment that extends testoise's, beside one that builds on jsdom in the same run.
import config from "./jest.config.js";

const own = (testEnvironment) => ({
	...config,
	testPathIgnorePatterns: ["/node_modules/"],
	testMatch: ["<rootDir>/dom/own-environment.test.ts"],
	testEnvironment,
	// Its environment says which builds of a package to take.
	testEnvironmentOptions: {},
});

export default {
	projects: [
		own("<rootDir>/dom/fixtures/own-environment.cjs"),
		own("<rootDir>/dom/fixtures/own-environment-testoise.cjs"),
	],
};
