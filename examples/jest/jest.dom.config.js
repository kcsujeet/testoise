// The same examples on testoise's own DOM instead of jsdom, then once more without the preset and with every shortcut off.
import preset from "../../dist/jest/preset.cjs";
import config from "./jest.config.js";

const page = {
	...config,
	...preset.default,
	// So the examples cover the speed edits too.
	testEnvironmentOptions: { ...config.testEnvironmentOptions, speedEdits: true },
	testPathIgnorePatterns: ["/node_modules/", "own-environment"],
};

const off = {
	...config,
	testEnvironment: "<rootDir>/../../dist/jest/environment.cjs",
	testEnvironmentOptions: {
		...config.testEnvironmentOptions,
		speedEdits: false,
		keepPackages: false,
		realTime: true,
	},
};

export default { projects: [page, off] };
