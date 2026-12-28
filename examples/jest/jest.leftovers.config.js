// One worker runs both files, one after the other.
import preset from "../../dist/jest/preset.cjs";
import config from "./jest.config.js";

export default {
	...config,
	...preset.default,
	testMatch: ["<rootDir>/leftovers/*.test.ts"],
};
