// On a project's own environment: first on jsdom as it is, then on testoise's page.
import { withTestoiseDom } from "../../dist/jest/config.js";
import config from "./jest.config.js";

const own = {
	...config,
	testPathIgnorePatterns: ["/node_modules/"],
	testMatch: ["<rootDir>/dom/own-environment.test.ts"],
	testEnvironment: "<rootDir>/dom/fixtures/own-environment.cjs",
	// Its environment says which builds of a package to take.
	testEnvironmentOptions: {},
};

export default { projects: [own, withTestoiseDom(own)] };
