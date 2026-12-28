// The same examples on testoise's own page instead of jsdom, then once more with every shortcut switched off.
import { withTestoiseDom } from "../../dist/jest/config.js";
import config from "./jest.config.js";

const off = {
	...config,
	testEnvironmentOptions: {
		...config.testEnvironmentOptions,
		speedEdits: false,
		keepPackages: false,
		realTime: true,
	},
};

const page = {
	...config,
	testPathIgnorePatterns: ["/node_modules/", "own-environment"],
};

export default { projects: [withTestoiseDom(page), withTestoiseDom(off)] };
