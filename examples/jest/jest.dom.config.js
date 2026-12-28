// The same examples on testoise's own page instead of jsdom, then once more with every shortcut switched off.
import config from "./jest.config.js";

const testEnvironment = "<rootDir>/../../dist/jest/environment.cjs";

const page = {
	...config,
	testEnvironment,
	testPathIgnorePatterns: ["/node_modules/", "own-environment"],
};

const off = {
	...config,
	testEnvironment,
	testEnvironmentOptions: {
		...config.testEnvironmentOptions,
		speedEdits: false,
		keepPackages: false,
		realTime: true,
	},
};

export default { projects: [page, off] };
